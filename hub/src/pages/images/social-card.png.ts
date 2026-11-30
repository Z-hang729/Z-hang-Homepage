import type { APIRoute } from 'astro';
import sharp from 'sharp';
import { escapeXML } from '../../lib/content';
import { profile } from '../../lib/site';

function label(value: unknown, limit: number) {
  const points = Array.from(String(value ?? '').trim().replace(/\s+/g, ' '));
  const visible = points.length > limit ? points.slice(0, limit - 1).join('') + '…' : points.join('');
  return escapeXML(visible);
}

function textSize(text: string, maximum: number) {
  return Math.min(maximum, Math.floor(1040 / Math.max(1, Array.from(text).length)));
}

export const GET: APIRoute = async () => {
  const title = label(profile.displayName, 24);
  const firstLine = label(profile.heroFirstLine, 28);
  const secondLine = label(profile.heroSecondLine, 28);
  const university = label(profile.university, 45);
  const disciplines = label([profile.degree, profile.secondDegreeShort].filter(Boolean).join(' × '), 52);
  const art = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="#f8f7f3"/>
  <g fill="none" stroke="#6e9e9d" opacity=".42">
    <ellipse cx="890" cy="290" rx="280" ry="120" transform="rotate(-30 890 290)"/>
    <ellipse cx="890" cy="290" rx="240" ry="85" transform="rotate(-30 890 290)"/>
    <ellipse cx="890" cy="290" rx="200" ry="50" transform="rotate(-30 890 290)"/>
  </g>
  <path d="M80 477h1040" stroke="#dbe0db"/>
  <g font-family="Georgia,serif">
    <text x="80" y="228" fill="#1c343c" font-size="${textSize(title, 88)}">${title}</text>
    <text x="80" y="327" fill="#286b70" font-size="${textSize(firstLine, 41)}">${firstLine}</text>
    <text x="80" y="386" fill="#286b70" font-size="${textSize(secondLine, 41)}">${secondLine}</text>
  </g>
  <g font-family="sans-serif" fill="#536465" font-size="26">
    <text x="80" y="530" font-size="${textSize(university, 26)}">${university}</text>
    <text x="80" y="568" font-size="${textSize(disciplines, 26)}">${disciplines}</text>
  </g>
</svg>`;
  const bytes = await sharp(Buffer.from(art)).png().toBuffer();
  return new Response(Uint8Array.from(bytes), { headers: { 'Content-Type': 'image/png' } });
};
