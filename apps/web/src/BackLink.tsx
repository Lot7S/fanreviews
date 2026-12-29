import type { MouseEvent } from "react";

export function canReturnToPreviousPage(
  referrer: string,
  currentUrl: string,
  historyLength: number,
) {
  if (!referrer || historyLength < 2) return false;
  try {
    return new URL(referrer).origin === new URL(currentUrl).origin;
  } catch {
    return false;
  }
}

export function BackLink({ className }: { className?: string }) {
  function goBack(event: MouseEvent<HTMLAnchorElement>) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    if (
      canReturnToPreviousPage(
        document.referrer,
        window.location.href,
        window.history.length,
      )
    ) {
      event.preventDefault();
      window.history.back();
    }
  }

  return (
    <a className={className} href="/" onClick={goBack}>
      ← Back
    </a>
  );
}
