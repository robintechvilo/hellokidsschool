import type { NextConfig } from "next";
import { withPayload } from "@payloadcms/next/withPayload";

const nextConfig: NextConfig = {
  images: {
    // Payload serves uploaded media from /api/media/file/* (local) or the R2 public URL (production).
    localPatterns: [{ pathname: "/api/media/file/**" }, { pathname: "/images/**" }, { pathname: "/*.png" }],
    remotePatterns: [
      // Vercel Blob (production media)
      // pathname "/**" is required: admin uploads are stored in sub-folders (<objectKey>/<file>.webp),
      // and without it Vercel's optimizer only accepts files at the store root.
      { protocol: "https", hostname: "*.public.blob.vercel-storage.com", pathname: "/**" },
      ...(process.env.S3_PUBLIC_URL ? [new URL(`${process.env.S3_PUBLIC_URL.replace(/\/$/, "")}/**`)] : []),
    ],
  },
};

export default withPayload(nextConfig, { devBundleServerPackages: false });
