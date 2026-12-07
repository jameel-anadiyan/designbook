import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Clock, PlayCircle, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { Badge, PageHeader, Skeleton } from '@/components/ui/misc';
import { useAuth } from '@/features/auth/auth-context';
import { useAgeBands } from '@/features/designs/queries';
import { supabase } from '@/lib/supabase';
import { errorMessage } from '@/lib/utils';

export function SettingsPage() {
  const { profile } = useAuth();
  const qc = useQueryClient();
  const ageBandsQ = useAgeBands();

  const [greenDraft, setGreenDraft] = useState<string | null>(null);
  const [amberDraft, setAmberDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [releasing, setReleasing] = useState(false);

  const greenStr = greenDraft ?? String(ageBandsQ.data?.green_max ?? 30);
  const amberStr = amberDraft ?? String(ageBandsQ.data?.amber_max ?? 90);

  const greenNum = Number(greenStr);
  const amberNum = Number(amberStr);

  const greenValid = Number.isInteger(greenNum) && greenNum >= 1 && greenNum <= 3650;
  const amberValid = Number.isInteger(amberNum) && amberNum > greenNum && amberNum <= 3650;
  const isDirty =
    ageBandsQ.data !== undefined &&
    (greenNum !== ageBandsQ.data.green_max || amberNum !== ageBandsQ.data.amber_max);

  const handleSaveAgeBands = async () => {
    if (!greenValid || !amberValid || saving) return;
    setSaving(true);
    try {
      const { error } = await supabase.from('app_settings').upsert({
        key: 'age_bands',
        value: { green_max: greenNum, amber_max: amberNum },
        updated_at: new Date().toISOString(),
        updated_by: profile?.id ?? null,
      });
      if (error) throw error;
      await qc.invalidateQueries({ queryKey: ['app_settings'] });
      setGreenDraft(null);
      setAmberDraft(null);
      toast.success('Age-band thresholds saved', {
        description: `Green: 0–${greenNum}d · Amber: ${greenNum + 1}–${amberNum}d · Red: ${amberNum + 1}d+`,
      });
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const handleReleaseExpiredHolds = async () => {
    if (releasing) return;
    setReleasing(true);
    try {
      const { data, error } = await supabase.rpc('release_expired_holds');
      if (error) throw new Error(error.message);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['designs'] }),
        qc.invalidateQueries({ queryKey: ['dashboard'] }),
        qc.invalidateQueries({ queryKey: ['reports'] }),
      ]);
      const n = Number(data ?? 0);
      toast.success(
        n > 0
          ? `Released ${n} expired hold${n === 1 ? '' : 's'}`
          : 'No expired holds found',
      );
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setReleasing(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        eyebrow="Administration"
        title="Settings"
        description="Configure showroom stock age-band thresholds and run maintenance actions."
      />

      {/* Age Band Settings */}
      <section className="card space-y-5 p-5 sm:p-6">
        <div>
          <h2 className="text-lg font-semibold text-teal-800">Stock Age-Band Thresholds</h2>
          <p className="mt-1 text-sm text-ink-soft">
            Controls the colour of age tags on every design tile, detail view, and age report based on days spent at the current outlet.
          </p>
        </div>

        {ageBandsQ.isLoading ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Skeleton className="h-16 rounded-xl" />
            <Skeleton className="h-16 rounded-xl" />
          </div>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Fresh / Green maximum (days)"
                required
                error={!greenValid ? 'Enter a whole number from 1 to 3650.' : undefined}
              >
                {(id) => (
                  <Input
                    id={id}
                    type="number"
                    min={1}
                    max={3650}
                    value={greenStr}
                    onChange={(e) => setGreenDraft(e.target.value)}
                    className="tabular"
                  />
                )}
              </Field>

              <Field
                label="Moderate / Amber maximum (days)"
                required
                error={!amberValid ? `Must be greater than ${greenValid ? greenNum : 0} days.` : undefined}
              >
                {(id) => (
                  <Input
                    id={id}
                    type="number"
                    min={2}
                    max={3650}
                    value={amberStr}
                    onChange={(e) => setAmberDraft(e.target.value)}
                    className="tabular"
                  />
                )}
              </Field>
            </div>

            {/* Live Badge Preview */}
            <div className="rounded-2xl border border-line bg-teal-50/50 p-4">
              <p className="label-caps mb-2.5">Live tag preview</p>
              <div className="flex flex-wrap items-center gap-3">
                <Badge tone="ok" className="tabular px-3 py-1">
                  <Clock className="size-3.5" /> 0 – {greenValid ? greenNum : '—'} days (Fresh)
                </Badge>
                <Badge tone="hold" className="tabular px-3 py-1">
                  <Clock className="size-3.5" /> {greenValid ? greenNum + 1 : '—'} –{' '}
                  {amberValid ? amberNum : '—'} days (Moderate)
                </Badge>
                <Badge tone="error" className="tabular px-3 py-1">
                  <Clock className="size-3.5" /> {amberValid ? `${amberNum + 1}+` : '—'} days (Slow-moving)
                </Badge>
              </div>
            </div>

            <div className="flex justify-end">
              <Button
                id="settings-save-age-bands"
                type="button"
                loading={saving}
                disabled={!greenValid || !amberValid || !isDirty}
                onClick={() => void handleSaveAgeBands()}
              >
                <Save /> Save age bands
              </Button>
            </div>
          </>
        )}
      </section>

      {/* Maintenance: Release expired holds */}
      <section className="card flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div>
          <h2 className="text-lg font-semibold text-teal-800">Expired Customer &amp; Rejection Holds</h2>
          <p className="mt-1 text-sm text-ink-soft">
            Immediately release any holds whose expiry date has passed and return those pieces to Available stock.
          </p>
        </div>
        <Button
          id="settings-release-expired-holds"
          type="button"
          variant="secondary"
          loading={releasing}
          onClick={() => void handleReleaseExpiredHolds()}
          className="shrink-0"
        >
          <PlayCircle /> Release expired holds
        </Button>
      </section>
    </div>
  );
}
