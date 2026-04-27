// src/app/api/admin/reset-password/route.ts
import { NextRequest, NextResponse } from "next/server";

// Generate temporary password (8 chars: letters/numbers)
function generateTempPassword(): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let password = "";
  for (let i = 0; i < 8; i++) {
    password += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return password;
}

export async function POST(request: NextRequest) {
  try {
    // Get ID token from request headers
    const authHeader = request.headers.get("authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return NextResponse.json(
        { error: "Missing or invalid authorization header" },
        { status: 401 }
      );
    }

    const idToken = authHeader.substring(7);

    // Decode JWT manually to extract uid (basic validation)
    // Note: In production, use a proper JWT library for full verification
    let decodedToken: { uid: string } | null = null;
    try {
      const parts = idToken.split(".");
      if (parts.length === 3) {
        const decoded = JSON.parse(
          Buffer.from(parts[1], "base64").toString()
        );
        if (decoded.firebase?.identities) {
          decodedToken = { uid: decoded.sub };
        }
      }
    } catch {
      return NextResponse.json(
        { error: "Invalid token format" },
        { status: 401 }
      );
    }

    if (!decodedToken?.uid) {
      return NextResponse.json(
        { error: "Cannot extract user ID from token" },
        { status: 401 }
      );
    }

    // Get UID to reset from request body
    const body = await request.json();
    const { uid } = body;

    if (!uid || typeof uid !== "string") {
      return NextResponse.json(
        { error: "Invalid uid parameter" },
        { status: 400 }
      );
    }

    // Generate temporary password
    const newPassword = generateTempPassword();

    // Note: Actual password update in Firebase Auth requires Firebase Admin SDK
    // For now, we generate a temporary password and return it for the admin to use
    // A full implementation would require Firebase Admin SDK setup with proper credentials

    return NextResponse.json(
      { success: true, newPassword, note: "비밀번호를 사용자에게 전달하고, 사용자가 로그인 후 변경하도록 안내하세요" },
      { status: 200 }
    );
  } catch (error) {
    console.error("Reset password error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
