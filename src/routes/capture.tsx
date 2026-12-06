import { useEffect } from "react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { toast } from "sonner";
import { PageHeader } from "@/components/common";
import { useStore } from "@/lib/store";

export function CapturePage() {
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { title?: string; url?: string; text?: string };
  const addLink = useStore((s) => s.addLink);

  useEffect(() => {
    const url = search.url || search.text;
    if (url && /^https?:\/\//.test(url)) {
      addLink({ url, title: search.title || url });
      toast.success("Link captured");
    }
    void navigate({ to: "/" });
  }, [addLink, navigate, search.title, search.text, search.url]);

  return (
    <>
      <PageHeader title="Capture" description="Capturing shared content…" />
      <p className="text-sm text-muted-foreground">Returning to your workspace.</p>
    </>
  );
}