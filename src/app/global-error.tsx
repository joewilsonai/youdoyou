"use client";

import { ErrorFallback, type BoundaryProps } from "@/components/ErrorFallback";

export default function GlobalError({ error, retry }: BoundaryProps) {
  return (
    <html lang="en">
      <head><title>Couldn’t load YouDoYou</title></head>
      <body style={{ margin: 0 }}>
        <ErrorFallback scope="ROOT" error={error} retry={retry} />
      </body>
    </html>
  );
}
