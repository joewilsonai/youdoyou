import { useEffect, useRef, type ReactNode } from "react";

export function JobFlowHeading({ context, children }: { context: string; children: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const title = ref.current;
    if (!title || document.querySelector("dialog[open], [aria-modal='true']")) return;
    title.focus({ preventScroll: true });
    if (title.getBoundingClientRect().top < 70) window.scrollTo({ top: 0 });
  }, []);

  return (
    <div>
      <p className="flow-context">{context}</p>
      <h1 className="flow-heading" tabIndex={-1} ref={ref}>{children}</h1>
    </div>
  );
}
