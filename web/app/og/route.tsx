import { ImageResponse } from "next/og";

// The same picture for everyone, so it is made once at build time.
export const dynamic = "force-static";

/**
 * The share image for the landing page: what a pasted link to Nomikai shows.
 * Satori supports flexbox only, hence the display:flex everywhere. The colours
 * are the light theme's tokens from globals.css.
 */
export function GET() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: "#f3f2f2",
          color: "#201e1d",
          padding: 72,
          fontFamily: "sans-serif",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            borderBottom: "6px solid #201e1d",
            paddingBottom: 28,
          }}
        >
          <div style={{ display: "flex", width: 28, height: 28, borderRadius: 6, background: "#ec3013", marginRight: 20 }} />
          <div style={{ display: "flex", fontSize: 54, fontWeight: 800, letterSpacing: -2 }}>
            NOMIKAI
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontSize: 92, fontWeight: 800, letterSpacing: -4, lineHeight: 1.05 }}>
            Keep track of what you drink, together.
          </div>
          <div style={{ display: "flex", fontSize: 36, opacity: 0.72, marginTop: 28 }}>
            A drink diary you share with friends.
          </div>
        </div>
      </div>
    ),
    { width: 1200, height: 630 },
  );
}
