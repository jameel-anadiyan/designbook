import { Link } from 'react-router';
import { Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/misc';
import { DesignCatalogue } from './DesignCatalogue';

export function AllDesignsPage() {
  return (
    <div>
      <PageHeader
        eyebrow="Showroom catalogue"
        title="All Designs"
        description="Browse every outlet's pieces in real time — filter, shortlist for customers, or request an available piece."
        actions={
          <Button id="all-designs-upload-btn" asChild>
            <Link to="/upload">
              <Upload /> Upload design
            </Link>
          </Button>
        }
      />
      <DesignCatalogue groupByLifecycle />
    </div>
  );
}
