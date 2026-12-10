const rawApiUrl = import.meta.env.VITE_API_URL;

// In production on Vercel, always prefer same-origin `/api` (proxied via frontend/vercel.json)
// so HttpOnly auth cookies stay first-party and are never blocked by browsers.
const resolvedApiUrl = import.meta.env.PROD
  ? rawApiUrl && rawApiUrl.startsWith("/")
    ? rawApiUrl
    : "/api"
  : rawApiUrl ?? "http://localhost:3000/api";

export const config = {
  apiUrl: resolvedApiUrl,
  googleClientId: import.meta.env.VITE_GOOGLE_CLIENT_ID,
};
