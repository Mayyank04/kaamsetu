/**
 * Generates an authentic, camera-scannable QR code data URL.
 * Dynamically imports `qrcode` on demand so initial page JS stays lean across discovery routes.
 */
export async function generateQrDataUrl(text: string): Promise<string> {
  try {
    const QRCode = (await import("qrcode")).default;
    return await QRCode.toDataURL(text, {
      width: 280,
      margin: 2,
      color: {
        dark: "#153E35", // Deep Sovereign Forest Green
        light: "#F7F5F0", // Warm Ivory background
      },
      errorCorrectionLevel: "M",
    });
  } catch (err) {
    console.error("QR Code generation error:", err);
    return "";
  }
}
