import { ImageResponse } from "next/og";
import { LOGO_DATA_URI } from "./logo";

export function logoPng(size: number) {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={LOGO_DATA_URI} width={size} height={size} alt="" />
      </div>
    ),
    { width: size, height: size },
  );
}
