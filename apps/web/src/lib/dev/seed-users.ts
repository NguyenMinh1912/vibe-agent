export type DevSeedUser = {
  email: string;
  password: string;
  name: string;
  role: "admin" | "member";
};

export const DEV_SEED_USERS: readonly DevSeedUser[] = [
  { email: "alice@example.com", password: "password123", name: "Alice Anderson", role: "admin" },
  { email: "bob@example.com", password: "password123", name: "Bob Brown", role: "member" },
  { email: "carol@example.com", password: "password123", name: "Carol Clark", role: "member" },
  { email: "david@example.com", password: "password123", name: "David Davis", role: "member" },
  { email: "eve@example.com", password: "password123", name: "Eve Evans", role: "member" },
  { email: "frank@example.com", password: "password123", name: "Frank Foster", role: "member" },
  { email: "grace@example.com", password: "password123", name: "Grace Green", role: "member" },
  { email: "henry@example.com", password: "password123", name: "Henry Hill", role: "member" },
  { email: "ivy@example.com", password: "password123", name: "Ivy Irving", role: "member" },
  { email: "jack@example.com", password: "password123", name: "Jack Johnson", role: "member" },
];
