import type { APIRoute } from 'astro';
import { allEntries } from '../../lib/content';
import { displayImages, type DisplayImage } from '../../lib/display-images';
import { profile } from '../../lib/site';

export async function getStaticPaths() {
  const covers = new Set((await allEntries()).flatMap(entry => entry.data.cover ? [entry.data.cover] : []));
  const variants = new Map<string, DisplayImage>();
  for (const cover of covers) {
    for (const image of await displayImages(cover, 'cover')) variants.set(image.digest, image);
  }
  for (const image of await displayImages(profile.avatar, 'avatar')) variants.set(image.digest, image);
  return [...variants.values()].map(image => ({ params: { digest: image.digest }, props: { bytes: image.bytes } }));
}

export const GET: APIRoute = ({ props }) => new Response(props.bytes, {
  headers: { 'Content-Type': 'image/webp' },
});
