import Link from "next/link";

import {
  AuthProvider,
  RegisterForm,
} from "@/components/features/auth";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export default function RegisterPage() {
  return (
    <AuthProvider initialUser={null}>
      <Card>
        <CardHeader>
          <CardTitle>Create account</CardTitle>
        </CardHeader>
        <CardContent>
          <RegisterForm />
        </CardContent>
        <CardFooter className="justify-center text-sm text-muted-foreground">
          <span>
            Have an account?{" "}
            <Link href="/login" className="text-foreground underline">
              Log in
            </Link>
          </span>
        </CardFooter>
      </Card>
    </AuthProvider>
  );
}
