import { useState } from "react";
import { Download, Upload } from "lucide-react";
import { useStore } from "@/lib/store";
import { PageHeader, btnPrimary, btnSecondary, btnGhost, inputCls, Select } from "@/components/common";
import { cn } from "@/lib/utils";

export function ExportImportPanel() {
  const exportWorkspace = useStore((s) => s.exportWorkspace);
  const importWorkspace = useStore((s) => s.importWorkspace);
  const [mode, setMode] = useState<"export" | "import">("export");
  const [format, setFormat] = useState<"json" | "csv" | "md">("json");
  const [file, setFile] = useState<File | null>(null);

  const handleExport = () => {
    if (!format) return;
    exportWorkspace(format);
  };

  const handleImport = async () => {
    if (!file) return;
    const success = await importWorkspace(file);
    if (success) setFile(null);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Data management"
        actions={
          <div className="flex gap-2">
            <button className={btnSecondary} onClick={() => setMode("export")}>
              <Download className="h-4 w-4" /> Export
            </button>
            <button className={btnSecondary} onClick={() => setMode("import")}>
              <Upload className="h-4 w-4" /> Import
            </button>
          </div>
        }
      >
        <p className="text-sm text-muted-foreground">
          Export your workspace data at any time. Importing a JSON backup replaces your current
          workspace after confirmation. All data stays on your device.
        </p>
      </PageHeader>

      {mode === "export" && (
        <div className="space-y-3">
          <div className="flex gap-2">
            <Select
              value={format}
              onChange={setFormat}
              options={[
                { value: "json", label: "JSON (full backup)" },
                { value: "csv", label: "CSV (spreadsheet)" },
                { value: "md", label: "Markdown (readable notes)" },
              ]}
            />
            <button className={btnPrimary} onClick={handleExport}>
              <Download className="h-4 w-4" /> Export
            </button>
          </div>
          <p className="text-xs text-muted-foreground">Exports all links, tasks, notes, reminders, and tools.</p>
        </div>
      )}

      {mode === "import" && (
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">
            Choose a Waymark JSON backup. Importing replaces your current workspace after confirmation.
          </p>
          <input
            type="file"
            accept=".json"
            onChange={(e) => setFile(e.target.files?.[0] || null)}
            className={cn(inputCls, "mt-1")}
          />
          {file && (
            <p className="text-xs text-muted-foreground">Selected: {file.name}</p>
          )}
          <div className="flex gap-2">
            <button className={btnPrimary} onClick={handleImport} disabled={!file}>
              <Upload className="h-4 w-4" /> Import
            </button>
            <button className={btnGhost} onClick={() => setMode("export")}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}
