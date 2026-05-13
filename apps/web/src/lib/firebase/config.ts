// Shared by the client SDK and the dynamic service worker route. Lives
// in `lib/` (runtime-agnostic) so the route handler can import it server-
// side and the browser bundle can read it via NEXT_PUBLIC_ at build time.

export type FirebaseClientConfig = {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId: string;
  appId: string;
};

export function parseFirebaseClientConfig(
  raw: string | undefined,
): FirebaseClientConfig | null {
  if (!raw) return null;
  try {
    const obj = JSON.parse(raw) as Partial<FirebaseClientConfig>;
    if (
      typeof obj.apiKey === "string" &&
      typeof obj.authDomain === "string" &&
      typeof obj.projectId === "string" &&
      typeof obj.messagingSenderId === "string" &&
      typeof obj.appId === "string"
    ) {
      return {
        apiKey: obj.apiKey,
        authDomain: obj.authDomain,
        projectId: obj.projectId,
        storageBucket: obj.storageBucket,
        messagingSenderId: obj.messagingSenderId,
        appId: obj.appId,
      };
    }
    return null;
  } catch {
    return null;
  }
}
