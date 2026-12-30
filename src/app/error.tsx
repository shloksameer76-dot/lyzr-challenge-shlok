"use client";
import { Plain } from "@/components/plain";
/** Shown when a page could not be opened, most often because the database is still waking up. */
export default function Failed({ reset }: { error: Error; reset: () => void }) {
  return <Plain title="This page didn’t open"><p>The database may still be waking up. Nothing you did is lost.</p><p><button className="btn k" onClick={() => { reset(); location.reload(); }}>Try again</button></p><p className="mut sm">If it keeps happening, check DATABASE_URL and GEMINI_API_KEY in the project’s settings.</p></Plain>;
}
