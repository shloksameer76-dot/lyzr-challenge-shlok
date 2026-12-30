"use client";
export function tooBig(f: FormData) {
  const total = f.getAll("files").reduce((n, x) => n + (x instanceof File ? x.size : 0), 0);
  return total > 3_900_000 ? "These files are larger than 4 MB together. Add fewer, or smaller copies." : "";
}
