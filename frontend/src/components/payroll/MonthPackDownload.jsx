import { useState } from 'react';
import { Package } from 'lucide-react';
import { toast } from 'sonner';
import { useSession } from '@/context/SessionContext';
import { download, errorMessage, qs } from '@/services/api';
import { Button } from '@/components/ui/button';

/** The whole month in one ZIP: every report as a spreadsheet and a Payslips folder of PDFs. */
export function MonthPackDownload({ ym, company, disabled = false }) {
  const { can } = useSession();
  const [busy, setBusy] = useState(false);
  if (!can('payroll.read') || !can('reports.export')) return null;
  const save = async () => {
    if (busy || disabled) return;
    setBusy(true);
    try {
      await download(`/payroll/periods/${ym}/pack.zip${qs({ company })}`, `payroll-${ym}${company ? `-${company.toLowerCase()}` : ''}.zip`);
      toast.success('Downloaded: every report and the payslips folder in one ZIP');
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button size="sm" loading={busy} disabled={disabled} onClick={save} title="Every report as a spreadsheet, and a Payslips folder with each person's PDF payslip">
      {!busy && <Package aria-hidden />}All reports + payslips (ZIP)
    </Button>
  );
}
