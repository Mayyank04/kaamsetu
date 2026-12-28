import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isConfigured, isIsolatedDemoEnvironment } from "@/lib/env";
import { handleApiError, createSuccessResponse } from "@/lib/error/handler";
import { requireWorker, requireOwnedWorkerProfile } from "@/lib/auth/server";
import {
  isDemoPersistenceAllowed,
  isNetworkOrConnectivityError,
  localDemoStore,
} from "@/lib/demo/local-demo-store";

// Magic numbers validation for content verification (prevents MIME spoofing / SVG XSS / executables)
function isValidImageContent(buffer: Buffer, mimeType: string): boolean {
  if (buffer.length < 8) return false;

  // JPEG magic number: FF D8 FF
  if (mimeType === "image/jpeg") {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }

  // PNG magic number: 89 50 4E 47 0D 0A 1A 0A
  if (mimeType === "image/png") {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }

  // WEBP magic number: RIFF .... WEBP (requires at least 12 bytes)
  if (mimeType === "image/webp") {
    if (buffer.length < 12) return false;
    const isRiff =
      buffer[0] === 0x52 &&
      buffer[1] === 0x49 &&
      buffer[2] === 0x46 &&
      buffer[3] === 0x46;
    const isWebp =
      buffer[8] === 0x57 &&
      buffer[9] === 0x45 &&
      buffer[10] === 0x42 &&
      buffer[11] === 0x50;
    return isRiff && isWebp;
  }

  return false;
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireWorker();

    const formData = await request.formData();
    const file = formData.get("file") as File | null;
    const requestedProfileId = formData.get("workerProfileId") as string | null;
    const rawKind = (formData.get("kind") as string | null) || "portfolio";
    const uploadKind: "portfolio" | "avatar" =
      rawKind === "avatar" ? "avatar" : "portfolio";

    if (!file) {
      return NextResponse.json(
        {
          success: false,
          message:
            uploadKind === "avatar"
              ? "No image file provided for profile photo upload."
              : "No image file provided for portfolio upload.",
        },
        { status: 400 }
      );
    }

    // 1. Strict MIME type check (SVG/HTML/executables rejected)
    const validMimes = ["image/jpeg", "image/png", "image/webp"];
    if (!validMimes.includes(file.type)) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Unsupported file format. Please upload JPG, PNG, or WEBP images.",
        },
        { status: 400 }
      );
    }

    // 2. Maximum file size check (3MB for avatars, 5MB for portfolio work photos)
    const maxBytes =
      uploadKind === "avatar" ? 3 * 1024 * 1024 : 5 * 1024 * 1024;
    if (file.size > maxBytes) {
      return NextResponse.json(
        {
          success: false,
          message:
            uploadKind === "avatar"
              ? "Profile photo exceeds 3MB size limit."
              : "File exceeds 5MB size limit.",
        },
        { status: 400 }
      );
    }

    // 3. Inspect raw buffer & magic bytes
    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);

    if (!isValidImageContent(buffer, file.type)) {
      return NextResponse.json(
        {
          success: false,
          message:
            "File header does not match declared image type. Upload rejected.",
        },
        { status: 400 }
      );
    }

    // 4. Derive worker profile ID strictly from caller and verify ownership unconditionally
    const targetProfileId = requestedProfileId || user.workerProfileId || "";
    if (!targetProfileId) {
      return NextResponse.json(
        {
          success: false,
          message:
            "No worker profile linked to this account. Complete onboarding first.",
        },
        { status: 400 }
      );
    }

    await requireOwnedWorkerProfile(targetProfileId);

    // 5. Sanitize filename and prevent path traversal
    const safeExt =
      file.type === "image/png"
        ? "png"
        : file.type === "image/webp"
          ? "webp"
          : "jpg";
    const cleanBasename = file.name.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 32);
    const uniqueFileName = `${Date.now()}-${cleanBasename}.${safeExt}`;
    const folder = uploadKind === "avatar" ? "avatars" : "portfolio";
    const storagePath = `${user.id}/${targetProfileId}/${folder}/${uniqueFileName}`;

    const isStrictLiveProduction =
      process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();

    // 6. Production / Supabase Mode: Upload to Supabase Storage
    if (isConfigured.supabase) {
      try {
        const supabase = await createServerSupabaseClient();
        const bucket =
          uploadKind === "avatar" ? "avatars" : "portfolio-images";

        const { error: uploadError } = await supabase.storage
          .from(bucket)
          .upload(storagePath, buffer, {
            contentType: file.type,
            upsert: false,
          });

        if (!uploadError) {
          const {
            data: { publicUrl },
          } = supabase.storage.from(bucket).getPublicUrl(storagePath);

          if (uploadKind === "avatar") {
            await supabase
              .from("profiles")
              .update({ avatar_url: publicUrl, updated_at: new Date().toISOString() })
              .eq("id", user.id);
          }

          return createSuccessResponse({
            publicUrl,
            storagePath,
            fileName: file.name,
            fileSize: file.size,
            storageBucket: bucket,
            kind: uploadKind,
            isDemo: false,
          });
        }

        if (isStrictLiveProduction || !isDemoPersistenceAllowed()) {
          console.error("Supabase Storage error:", uploadError);
          return NextResponse.json(
            {
              success: false,
              message: "Storage upload failed. Please try again.",
            },
            { status: 500 }
          );
        }
      } catch (storageErr) {
        if (
          isStrictLiveProduction ||
          !isDemoPersistenceAllowed() ||
          !isNetworkOrConnectivityError(storageErr)
        ) {
          console.error("Supabase Storage exception:", storageErr);
          return NextResponse.json(
            {
              success: false,
              message: "Storage upload failed. Please try again.",
            },
            { status: 500 }
          );
        }
      }
    }

    // 7. Isolated Local / Demo Fallback (NEVER enabled in strict live production)
    if (isStrictLiveProduction || !isDemoPersistenceAllowed()) {
      return NextResponse.json(
        {
          success: false,
          message: "Storage backend unavailable in production mode.",
        },
        { status: 503 }
      );
    }

    const base64 = buffer.toString("base64");
    const dataUrl = `data:${file.type};base64,${base64}`;

    if (uploadKind === "avatar") {
      const localWp = localDemoStore.findWorkerProfileBySlugOrId(targetProfileId);
      if (localWp && (localWp.user_id === user.id || user.role === "admin")) {
        localDemoStore.saveWorkerProfile({
          ...localWp,
          avatar_url: dataUrl,
          updated_at: new Date().toISOString(),
        });
      }
    }

    return createSuccessResponse({
      publicUrl: dataUrl,
      storagePath,
      fileName: file.name,
      fileSize: file.size,
      storageBucket: "local-demo-cache",
      kind: uploadKind,
      isDemo: true,
      demoNotice:
        "Isolated demonstration storage: Images are validated by header bytes and retained in demo session storage.",
    });
  } catch (error) {
    return handleApiError(error);
  }
}
