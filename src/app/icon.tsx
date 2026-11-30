import { logoPng } from "@/lib/icon-image";

export const size = { width: 64, height: 64 };
export const contentType = "image/png";

export default function Icon() {
  return logoPng(64);
}
