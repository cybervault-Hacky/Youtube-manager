"use client";

/**
 * Catches failures inside the root layout itself (the only boundary that
 * can). Renders its own <html>/<body> because the root layout is gone.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#050506",
          color: "#fafafa",
          fontFamily: "system-ui, -apple-system, sans-serif",
          textAlign: "center",
          padding: "24px",
        }}
      >
        <div style={{ maxWidth: 420 }}>
          <h1 style={{ fontSize: 20, fontWeight: 600, margin: "12px 0 8px" }}>
            Something went wrong
          </h1>
          <p style={{ fontSize: 14, color: "#a1a1aa", lineHeight: 1.6, margin: 0 }}>
            The app failed to start this view. Your data is safe — retry, or come back in
            a moment.
          </p>
          {process.env.NODE_ENV === "development" && error.message && (
            <p
              style={{
                fontSize: 12,
                color: "#71717a",
                background: "rgba(255,255,255,0.04)",
                border: "1px solid rgba(255,255,255,0.08)",
                borderRadius: 8,
                padding: "8px 10px",
                marginTop: 14,
                wordBreak: "break-word",
              }}
            >
              {error.message}
            </p>
          )}
          <button
            type="button"
            onClick={reset}
            style={{
              marginTop: 22,
              padding: "10px 22px",
              borderRadius: 10,
              border: "none",
              background: "#e11d48",
              color: "#fff",
              fontSize: 14,
              fontWeight: 500,
              cursor: "pointer",
            }}
          >
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
