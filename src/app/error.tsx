"use client";

import { ErrorFallback, type BoundaryProps } from "@/components/ErrorFallback";

export default function PageError({ error, retry }: BoundaryProps) {
  return <ErrorFallback scope="PAGE" error={error} retry={retry} />;
}
