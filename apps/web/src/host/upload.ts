import type { UploadBinding } from "./roleBindings";

export async function upload(projectId: string, file: File): Promise<UploadBinding> {
  const path = `/api/v1/projects/${encodeURIComponent(projectId)}/host/uploads`;
  const response = await fetch(`${path}?${new URLSearchParams({ name: file.name })}`, {
    method: "POST",
    mode: "same-origin",
    redirect: "error",
    headers: { "Content-Type": "application/octet-stream" },
    body: file,
  });
  if (!response.ok) {
    const error = await response.json().catch(() => null) as { detail?: unknown } | null;
    throw new Error(typeof error?.detail === "string" ? error.detail : "Upload failed. Try again.");
  }
  return await response.json() as UploadBinding;
}
