import { useMemo } from 'react';
import { encodeQr, qrPath } from '../lib/qr';

/** QR code as crisp inline SVG (dark modules on parchment, 4-module quiet zone). */
export default function QrCode({ value, label, size = 208 }: { value: string; label: string; size?: number }) {
  const code = useMemo(() => {
    try {
      return encodeQr(value);
    } catch {
      return null;
    }
  }, [value]);
  if (code === null) return null;
  const total = code.size + 8;
  return (
    <svg className="qr" role="img" aria-label={label} width={size} height={size} viewBox={`0 0 ${total} ${total}`} shapeRendering="crispEdges">
      <rect width={total} height={total} fill="#f6ecd4" rx="2" />
      <path d={qrPath(code, 4)} fill="#120b07" />
    </svg>
  );
}
