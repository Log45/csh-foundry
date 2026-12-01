"use client";
import { useRef } from "react";
import type { Client } from "@/lib/api";
// Retain the request identity and exact bytes until completion. Retrying the same
// reservation rechecks metadata/authority on the server and never allocates a new version.
export function useUploadReservation() {
  const pending = useRef<
    | {
        id: string;
        file: File;
        format?: string;
        version?: string;
        checksum: string;
      }
    | undefined
  >(undefined);
  return {
    async reserve<T extends { id: string }>(
      api: Client,
      path: string,
      file: File,
      metadata: { checksum: string; format?: string },
    ) {
      if (
        pending.current &&
        (pending.current.file.name !== file.name ||
          pending.current.file.size !== file.size ||
          pending.current.checksum !== metadata.checksum ||
          pending.current.format !== metadata.format)
      )
        throw new Error(
          "A previous upload needs recovery. Retry with the original file or inspect version history before starting another upload.",
        );
      pending.current ??= {
        id: crypto.randomUUID(),
        file,
        format: metadata.format,
        checksum: metadata.checksum,
      };
      const version = await api<T>(`${path}/uploads`, "POST", {
        upload_id: pending.current.id,
        filename: file.name,
        size: file.size,
        ...metadata,
      });
      pending.current.version = version.id;
      return version;
    },
    complete(version?: string) {
      if (
        !version ||
        pending.current?.version === version ||
        pending.current?.id === version
      )
        pending.current = undefined;
    },
  };
}
