import { ImageResponse } from "next/og";

export const alt = "KAAMSETU — Every skill deserves to be seen, even without a degree.";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: "#153E35",
          color: "#F7F5F0",
          padding: "56px 64px",
          fontFamily: "system-ui, -apple-system, sans-serif",
          border: "12px solid #0B231E",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "18px" }}>
            <div
              style={{
                width: "60px",
                height: "60px",
                borderRadius: "6px",
                backgroundColor: "#E8C999",
                color: "#153E35",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: "28px",
                fontWeight: 800,
              }}
            >
              KS
            </div>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <span style={{ fontSize: "30px", fontWeight: 800, letterSpacing: "-0.02em" }}>
                KAAMSETU
              </span>
              <span style={{ fontSize: "16px", color: "#E8C999", fontWeight: 600 }}>
                Digital Skill Identity &amp; Workforce Discovery
              </span>
            </div>
          </div>

          <div
            style={{
              padding: "10px 18px",
              borderRadius: "4px",
              border: "1px solid rgba(232, 201, 153, 0.45)",
              backgroundColor: "rgba(232, 201, 153, 0.14)",
              color: "#E8C999",
              fontSize: "16px",
              fontWeight: 700,
            }}
          >
            0% Commission on Worker Wages
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "20px", maxWidth: "960px" }}>
          <div
            style={{
              fontSize: "58px",
              fontWeight: 800,
              lineHeight: 1.12,
              letterSpacing: "-0.025em",
              color: "#F7F5F0",
            }}
          >
            Every skill deserves to be seen, even without a degree.
          </div>
          <div style={{ fontSize: "24px", color: "rgba(247, 245, 240, 0.84)", lineHeight: 1.4 }}>
            Voice-assisted skill profiles in 39 Indian languages, scannable QR verification cards,
            and direct customer discovery without middlemen.
          </div>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            paddingTop: "24px",
            borderTop: "1px solid rgba(232, 201, 153, 0.28)",
            fontSize: "18px",
            color: "#E8C999",
            fontWeight: 600,
          }}
        >
          <span>Direct Dispatch Pilot: Guwahati Urban &amp; Shillong Urban</span>
          <span>Digital Profiles: All 36 States &amp; UTs</span>
        </div>
      </div>
    ),
    {
      ...size,
    }
  );
}
