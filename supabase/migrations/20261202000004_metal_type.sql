-- =====================================================================
-- Design Book · 0004_metal_type.sql
-- Adds metal_type ('18K Yellow','18K Rose','18K White','22K','PT950')
-- to designs, designs_v, create_design and update_design.
-- =====================================================================

alter table public.designs
  add column if not exists metal_type text
  check (metal_type is null or metal_type in ('18K Yellow', '18K Rose', '18K White', '22K', 'PT950'));

update public.designs
set metal_type = title
where metal_type is null
  and title in ('18K Yellow', '18K Rose', '18K White', '22K', 'PT950');

drop view if exists public.designs_v;
create view public.designs_v with (security_invoker = true) as
select d.*,
  floor(extract(epoch from now() - d.location_since)/86400)::int as age_days,
  case d.status when 'in_transfer' then 1
                when 'sold' then 2
                else 0 end as status_group,
  o.name as outlet_name, o.code as outlet_code, o.is_head_office as at_head_office,
  oo.name as origin_outlet_name,
  c.name as category_name,
  h.id as hold_id, h.hold_no, h.expires_at as hold_expires_at, h.reason as hold_reason,
  h.source as hold_source,
  t.id as open_transfer_id, t.status as transfer_status,
  t.from_outlet_id as transfer_from_outlet_id, t.to_outlet_id as transfer_to_outlet_id,
  case when t.ho_received_at is not null and t.status in ('received_at_ho')
       then floor(extract(epoch from now() - t.ho_received_at)/86400)::int end as transit_days,
  (select m.storage_path from public.design_media m
     where m.design_id = d.id and m.kind = 'thumbnail' and m.is_current) as thumb_path
from public.designs d
join public.outlets o on o.id = d.current_outlet_id
join public.outlets oo on oo.id = d.origin_outlet_id
join public.categories c on c.id = d.category_id
left join public.holds h on h.design_id = d.id and h.released_at is null
left join public.transfers t on t.design_id = d.id
  and t.status not in ('rejected','cancelled','completed','returned')
where d.deleted_at is null;

grant select on public.designs_v to authenticated;

create or replace function public.create_design(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_role public.app_role := public._require_role(array['shop_user','head_office','super_admin']::public.app_role[]);
  v_id uuid := coalesce((p->>'id')::uuid, gen_random_uuid());
  v_outlet uuid;
  v_sku text := upper(trim(coalesce(p->>'sku','')));
  v_barcode text := trim(coalesce(p->>'barcode',''));
  v_mrp numeric := (p->>'mrp')::numeric;
  v_cat uuid := (p->>'category_id')::uuid;
  v_metal text := coalesce(nullif(trim(p->>'metal_type'),''), nullif(trim(p->>'title'),''));
  v_kind public.media_kind;
  v_m jsonb;
  v_count int;
begin
  if v_role = 'shop_user' then
    v_outlet := public.auth_outlet();
  else
    v_outlet := coalesce((p->>'outlet_id')::uuid, public.auth_outlet(), public.head_office_id());
  end if;
  if not exists (select 1 from public.outlets where id = v_outlet and active) then
    perform public._fail('Outlet is not valid.');
  end if;
  if v_sku = '' then perform public._fail('SKU is required.'); end if;
  if v_barcode = '' then perform public._fail('Barcode is required.'); end if;
  if v_mrp is null or v_mrp <= 0 then perform public._fail('MRP must be greater than zero.'); end if;
  if not exists (select 1 from public.categories where id = v_cat and active) then
    perform public._fail('Choose a valid category.');
  end if;
  if v_metal is null or v_metal not in ('18K Yellow','18K Rose','18K White','22K','PT950') then
    perform public._fail('Choose a valid metal type.');
  end if;
  if exists (select 1 from public.designs where sku = v_sku) then perform public._fail('SKU already exists.'); end if;
  if exists (select 1 from public.designs where barcode = v_barcode) then perform public._fail('Barcode already exists.'); end if;
  if exists (select 1 from public.designs where id = v_id) then perform public._fail('Design id already used.'); end if;

  foreach v_kind in array enum_range(null::public.media_kind) loop
    select count(*) into v_count from jsonb_array_elements(coalesce(p->'media','[]'::jsonb)) e
      where e->>'kind' = v_kind::text;
    if v_kind = 'angle_3' then
      if v_count not in (0, 1) then perform public._fail('Media "angle 3" can be uploaded at most once.'); end if;
    else
      if v_count <> 1 then perform public._fail(format('Media "%s" is required.', replace(v_kind::text,'_',' '))); end if;
    end if;
  end loop;
  for v_m in select * from jsonb_array_elements(p->'media') loop
    if (v_m->>'path') not like v_id::text || '/' || (v_m->>'kind') || '/%' then
      perform public._fail('Media path does not match the design.');
    end if;
    if not public._object_exists('design-media', v_m->>'path') then
      perform public._fail(format('Media "%s" was not uploaded.', v_m->>'kind'));
    end if;
  end loop;

  insert into public.designs (id, sku, barcode, category_id, mrp, metal_type, title, notes,
    origin_outlet_id, current_outlet_id, location_since, created_by)
  values (v_id, v_sku, v_barcode, v_cat, round(v_mrp, 2), v_metal, v_metal,
    nullif(trim(p->>'notes'),''), v_outlet, v_outlet, now(), auth.uid());

  insert into public.design_media (design_id, kind, storage_path, mime, bytes, width, height, duration_s, uploaded_by)
  select v_id, (e->>'kind')::public.media_kind, e->>'path', e->>'mime', (e->>'bytes')::int,
         (e->>'width')::int, (e->>'height')::int, (e->>'duration_s')::numeric, auth.uid()
  from jsonb_array_elements(p->'media') e;

  insert into public.design_locations (design_id, outlet_id, arrived_at) values (v_id, v_outlet, now());
  perform public._log(v_id, null, 'created', v_outlet,
    jsonb_build_object('sku', v_sku, 'barcode', v_barcode, 'mrp', v_mrp, 'category_id', v_cat, 'metal_type', v_metal));
  return v_id;
end $$;

create or replace function public.update_design(p_id uuid, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  d public.designs := public._lock_design(p_id);
  v_new public.designs;
  v_diff jsonb := '{}';
  v_in_metal text;
begin
  if not public._can_manage(d) then perform public._fail('Only the owner outlet or Head Office can edit this design.'); end if;
  if d.status in ('requested','in_transfer') then perform public._fail('Cannot edit while the design is requested or in transfer.'); end if;
  if d.status = 'sold' and not public.is_staff() then perform public._fail('Cannot edit a sold design. Unmark sold first.'); end if;

  v_new := d;
  if p ? 'sku' then v_new.sku := upper(trim(p->>'sku')); end if;
  if p ? 'barcode' then v_new.barcode := trim(p->>'barcode'); end if;
  if p ? 'category_id' then v_new.category_id := (p->>'category_id')::uuid; end if;
  if p ? 'mrp' then v_new.mrp := round((p->>'mrp')::numeric, 2); end if;
  if p ? 'metal_type' or p ? 'title' then
    v_in_metal := coalesce(nullif(trim(p->>'metal_type'),''), nullif(trim(p->>'title'),''));
    if v_in_metal is not null then
      v_new.metal_type := v_in_metal;
      v_new.title := v_in_metal;
    end if;
  end if;
  if p ? 'notes' then v_new.notes := nullif(trim(p->>'notes'),''); end if;

  if v_new.sku = '' or v_new.barcode = '' then perform public._fail('SKU and barcode are required.'); end if;
  if v_new.mrp is null or v_new.mrp <= 0 then perform public._fail('MRP must be greater than zero.'); end if;
  if v_new.sku <> d.sku and exists (select 1 from public.designs where sku = v_new.sku) then perform public._fail('SKU already exists.'); end if;
  if v_new.barcode <> d.barcode and exists (select 1 from public.designs where barcode = v_new.barcode) then perform public._fail('Barcode already exists.'); end if;
  if v_new.category_id <> d.category_id and not exists (select 1 from public.categories where id = v_new.category_id and active) then
    perform public._fail('Choose a valid category.');
  end if;

  if v_new.sku is distinct from d.sku then v_diff := v_diff || jsonb_build_object('sku', jsonb_build_array(d.sku, v_new.sku)); end if;
  if v_new.barcode is distinct from d.barcode then v_diff := v_diff || jsonb_build_object('barcode', jsonb_build_array(d.barcode, v_new.barcode)); end if;
  if v_new.category_id is distinct from d.category_id then v_diff := v_diff || jsonb_build_object('category_id', jsonb_build_array(d.category_id, v_new.category_id)); end if;
  if v_new.mrp is distinct from d.mrp then v_diff := v_diff || jsonb_build_object('mrp', jsonb_build_array(d.mrp, v_new.mrp)); end if;
  if v_new.metal_type is distinct from d.metal_type then v_diff := v_diff || jsonb_build_object('metal_type', jsonb_build_array(d.metal_type, v_new.metal_type)); end if;
  if v_new.notes is distinct from d.notes then v_diff := v_diff || jsonb_build_object('notes', jsonb_build_array(d.notes, v_new.notes)); end if;
  if v_diff = '{}' then return; end if;

  update public.designs set sku = v_new.sku, barcode = v_new.barcode, category_id = v_new.category_id,
    mrp = v_new.mrp, metal_type = v_new.metal_type, title = v_new.title, notes = v_new.notes
  where id = p_id;
  perform public._log(p_id, null, 'edited', d.current_outlet_id, v_diff);
end $$;
