import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { IconButton } from "../components/IconButton";
import { StructurePreview } from "./PoseBrowser";
import "./representativeResults.css";

interface Representative {
  rank: number;
  population: number;
  source_frame: number;
  original_frame?: number | null;
  time_ns: number;
  step: number;
  member: string;
  sha256: string;
}

export function RepresentativeResults({ url }: { url: string }) {
  const [index, select] = useState(0);
  const query = useQuery({
    queryKey: ["run-representatives", url],
    queryFn: async ({ signal }) => {
      const response = await fetch(url, { signal, mode: "same-origin", cache: "no-store", redirect: "error" });
      if (!response.ok) throw new Error("Representatives unavailable");
      return await response.json() as { rows: Representative[] };
    },
    retry: false, gcTime: 0, staleTime: Infinity,
  });
  if (query.isPending) return <span role="status">Checking representative files…</span>;
  if (query.isError) return <div role="alert">
    Could not verify the representatives. Download the run files for inspection.{" "}
    <button type="button" className="secondary-button compact-button"
      onClick={() => void query.refetch()}>Retry</button>
  </div>;
  const { rows } = query.data;
  const current = rows[index];
  if (!current) return <span role="status">No representatives available.</span>;
  return <section className="representative-results" aria-label="Cluster representatives">
    <div className="representative-controls">
      <IconButton label="Previous representative" disabled={index === 0}
        onClick={() => select(index - 1)}><ChevronLeft size={16} /></IconButton>
      <select aria-label="Representative by population" value={current.rank} onChange={e => select(e.target.selectedIndex)}>
        {rows.map(row => <option key={row.rank} value={row.rank}>Rank {row.rank}</option>)}
      </select>
      <IconButton label="Next representative" disabled={index === rows.length - 1}
        onClick={() => select(index + 1)}><ChevronRight size={16} /></IconButton>
    </div>
    <div role="status" aria-atomic="true">
      <span className="sr-only">Rank {current.rank}. </span>
      <strong>{current.population} {current.population === 1 ? "frame" : "frames"} in cluster</strong>
      {current.rank === 1 && <span> · Primary PDB</span>}
      <small>Producer-reported · Source frame {current.source_frame} (zero-based){current.original_frame != null && <> · Original frame {current.original_frame} (zero-based)</>} · Time {current.time_ns} ns · Step {current.step}</small>
    </div>
    <StructurePreview key={current.rank} url={`${url}/${current.rank}`}
      fallback="Download the representative archive for inspection." />
    <details>
      <summary>Verified file · {current.member}</summary>
      <code>SHA-256 {current.sha256}</code>
    </details>
  </section>;
}
