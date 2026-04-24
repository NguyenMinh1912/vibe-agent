import Link from "next/link";
import { Suspense } from "react";

import {
  AuthProvider,
  LoginForm,
} from "@/components/features/auth";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export default function LoginPage() {
  return (
    <AuthProvider initialUser={null}>
      <Card>
        <CardHeader>
          <CardTitle>Log in</CardTitle>
        </CardHeader>
        <CardContent>
          <Suspense fallback={null}>
            <LoginForm />
          </Suspense>
        </CardContent>
        <CardFooter className="justify-center text-sm text-muted-foreground">
          <span>
            No account?{" "}
            <Link href="/register" className="text-foreground underline">
              Sign up
            </Link>
          </span>
        </CardFooter>
      </Card>
    </AuthProvider>
  );
}
