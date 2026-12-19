import { useState } from 'react';
import { Upload, Download, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { Modal } from '@/components/ui/Dialog';
import { Button } from '@/components/ui/Button';
import { Select, Textarea } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';
import { useAppStore } from '@/stores/app.store';
import { useUIStore } from '@/stores/ui.store';
import {
  downloadTextFile,
  exportItemsToCsv,
  exportItemsToTsv,
  parseImportContent,
  type ParsedImportData,
} from '@/core/services/ExportService';
import { detectDuplicates } from '@/core/services/VocabularyService';
import { getErrorMessage } from '@/core/utils/errors';
import { useI18n } from '@/core/i18n/useI18n';

export function ImportExportModal({
  open,
  onOpenChange,
  initialMode = 'export',
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialMode?: 'import' | 'export';
}) {
  const [mode, setMode] = useState<'import' | 'export'>(initialMode);
  const items = useAppStore((s) => s.items);
  const sets = useAppStore((s) => s.sets);
  const progressMap = useAppStore((s) => s.progressMap);
  const exportFullBackupJson = useAppStore((s) => s.exportFullBackupJson);
  const applyImport = useAppStore((s) => s.applyImport);
  const pushToast = useUIStore((s) => s.pushToast);
  const { t } = useI18n();

  const [rawImport, setRawImport] = useState('');
  const [targetSetId, setTargetSetId] = useState('');
  const [preview, setPreview] = useState<ParsedImportData | null>(null);
  const [importing, setImporting] = useState(false);

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    try {
      const content = await file.text();
      setRawImport(content);
      const parsed = parseImportContent(content, file.name);
      setPreview(parsed);
    } catch (err) {
      pushToast(getErrorMessage(err, 'Không đọc được file import.'), 'error');
    }
  };

  const handleParseText = () => {
    try {
      const parsed = parseImportContent(rawImport);
      setPreview(parsed);
    } catch (err) {
      pushToast(getErrorMessage(err, 'Nội dung không hợp lệ.'), 'error');
    }
  };

  const handleConfirmImport = async () => {
    if (!preview) return;
    setImporting(true);
    try {
      const res = await applyImport(preview, targetSetId || null);
      pushToast(
        `Đã nhập +${res.addedItems} từ mới${res.restoredProgress ? ` và ${res.restoredProgress} tiến độ` : ''}.`,
        'success'
      );
      setPreview(null);
      setRawImport('');
      onOpenChange(false);
    } catch (err) {
      pushToast(getErrorMessage(err, 'Lỗi khi lưu dữ liệu import.'), 'error');
    } finally {
      setImporting(false);
    }
  };

  const duplicateCount = preview
    ? preview.items.filter((it) => detectDuplicates(it.term, it.pos, items).length > 0).length
    : 0;

  return (
    <Modal open={open} onOpenChange={onOpenChange} title={t.vocabulary.ieTitle} maxWidth="max-w-xl">
      <div className="p-5 space-y-5">
        <div className="flex gap-1 bg-surface-secondary p-1 rounded-[9px] text-xs font-medium w-fit">
          <button
            onClick={() => setMode('export')}
            className={`px-3 py-1.5 rounded-[7px] transition-ui ${mode === 'export' ? 'bg-surface text-text-primary shadow-subtle' : 'text-text-secondary'}`}
          >
            {t.vocabulary.ieExportTab}
          </button>
          <button
            onClick={() => setMode('import')}
            className={`px-3 py-1.5 rounded-[7px] transition-ui ${mode === 'import' ? 'bg-surface text-text-primary shadow-subtle' : 'text-text-secondary'}`}
          >
            {t.vocabulary.ieImportTab}
          </button>
        </div>

        {mode === 'export' ? (
          <div className="space-y-3">
            <div className="p-4 rounded-[10px] border border-border flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold">{t.vocabulary.ieJsonTitle}</div>
                <div className="text-xs text-text-secondary">{t.vocabulary.ieJsonDesc}</div>
              </div>
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  const json = exportFullBackupJson();
                  downloadTextFile(`lexiflow-backup-${new Date().toISOString().slice(0, 10)}.json`, json, 'application/json');
                  pushToast('Đã xuất bản sao lưu JSON.', 'success');
                }}
              >
                <Download className="w-3.5 h-3.5" /> JSON
              </Button>
            </div>
            <div className="p-4 rounded-[10px] border border-border flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold">{t.vocabulary.ieCsvTitle}</div>
                <div className="text-xs text-text-secondary">{t.vocabulary.ieCsvDesc}</div>
              </div>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  downloadTextFile('lexiflow-vocabulary.csv', exportItemsToCsv(items, progressMap), 'text/csv');
                  pushToast('Đã xuất file CSV.', 'success');
                }}
              >
                <Download className="w-3.5 h-3.5" /> CSV
              </Button>
            </div>
            <div className="p-4 rounded-[10px] border border-border flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold">{t.vocabulary.ieTsvTitle}</div>
                <div className="text-xs text-text-secondary">{t.vocabulary.ieTsvDesc}</div>
              </div>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  downloadTextFile('lexiflow-flashcards.tsv', exportItemsToTsv(items), 'text/tab-separated-values');
                  pushToast('Đã xuất file TSV.', 'success');
                }}
              >
                <Download className="w-3.5 h-3.5" /> TSV
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-[9px] bg-surface-secondary border border-border text-xs font-medium cursor-pointer hover:border-primary/50">
                <Upload className="w-3.5 h-3.5" />
                <span>{t.vocabulary.iePickFile}</span>
                <input
                  type="file"
                  accept=".json,.csv,.txt"
                  className="hidden"
                  onChange={(e) => void handleFileChange(e.target.files?.[0])}
                />
              </label>
              <Select
                value={targetSetId}
                onChange={(e) => setTargetSetId(e.target.value)}
                className="w-56"
              >
                <option value="">({t.common.none})</option>
                {sets.map((s) => (
                  <option key={s.id} value={s.id}>
                    {t.vocabulary.ieAssignCollection}: {s.title}
                  </option>
                ))}
              </Select>
            </div>

            <Textarea
              rows={5}
              value={rawImport}
              onChange={(e) => setRawImport(e.target.value)}
              placeholder={t.vocabulary.iePastePlaceholder}
            />

            {!preview ? (
              <div className="flex justify-end">
                <Button variant="secondary" disabled={!rawImport.trim()} onClick={handleParseText}>
                  {t.vocabulary.ieCheckPreview}
                </Button>
              </div>
            ) : (
              <div className="p-4 rounded-[10px] border border-border bg-surface-secondary/50 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-success">
                    <CheckCircle2 className="w-4 h-4" />
                    {preview.items.length} {t.common.words} ({preview.format})
                  </span>
                  {duplicateCount > 0 ? (
                    <Badge tone="warning">
                      <AlertTriangle className="w-3 h-3" /> {duplicateCount} {t.vocabulary.ieDuplicates}
                    </Badge>
                  ) : null}
                </div>
                <div className="max-h-36 overflow-y-auto text-xs space-y-1">
                  {preview.items.slice(0, 20).map((it, i) => (
                    <div key={i} className="flex justify-between gap-2">
                      <span className="font-medium text-text-primary">{it.term}</span>
                      <span className="text-text-secondary truncate">{it.meanings_vi.join(', ')}</span>
                    </div>
                  ))}
                  {preview.items.length > 20 ? (
                    <div className="text-text-secondary">...và {preview.items.length - 20} từ khác</div>
                  ) : null}
                </div>
                <div className="flex justify-end gap-2 pt-1">
                  <Button size="sm" variant="secondary" onClick={() => setPreview(null)}>
                    {t.vocabulary.ieCancelPreview}
                  </Button>
                  <Button size="sm" variant="primary" disabled={importing} onClick={() => void handleConfirmImport()}>
                    {importing ? t.common.saving : t.vocabulary.ieConfirmImport}
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
