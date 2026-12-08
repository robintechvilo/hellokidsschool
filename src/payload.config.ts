import crypto from "crypto";
import path from "path";
import { fileURLToPath } from "url";
import { buildConfig } from "payload";
import { sqliteAdapter } from "@payloadcms/db-sqlite";
import { postgresAdapter } from "@payloadcms/db-postgres";
import { s3Storage } from "@payloadcms/storage-s3";
import { vercelBlobStorage } from "@payloadcms/storage-vercel-blob";
import { importExportPlugin } from "@payloadcms/plugin-import-export";
import { resendAdapter } from "@payloadcms/email-resend";
import sharp from "sharp";
import { dbUri, isPostgres, useBlob, useS3 } from "./payload/env";

import { Users } from "./payload/collections/Users";
import { Media } from "./payload/collections/Media";
import { Events, Facilities, Faqs, Programs, Team, Testimonials } from "./payload/collections/content";
import { Admissions, Messages, VisitBookings } from "./payload/collections/leads";
import { allGlobals } from "./payload/globals";
import { collectionPath, PAGE_PATHS } from "./payload/groups";

const dirname = path.dirname(fileURLToPath(import.meta.url));

// Payload converts an upload to WebP, writes the result back into the SAME temp file, then makes
// the resized copies from that file. libvips' file cache would still hold the old file's header,
// so the resize fails ("webpload: images do not match between header and image data").
// Turning the cache off makes every read see the current file.
sharp.cache(false);

// Database + storage decisions live in ./payload/env.ts (shared with the Media collection).
const db = isPostgres
  ? postgresAdapter({ pool: { connectionString: dbUri }, migrationDir: path.resolve(dirname, "migrations"), push: false })
  : sqliteAdapter({ client: { url: dbUri } });

// Secret folder for lead exports in the public Blob store (derived from PAYLOAD_SECRET).
const privateFilesPrefix = `private-${crypto
  .createHash("sha256")
  .update(process.env.PAYLOAD_SECRET || "dev")
  .digest("hex")
  .slice(0, 32)}`;

const serverURL =
  process.env.NEXT_PUBLIC_SERVER_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "");

if (process.env.NODE_ENV === "production" && isPostgres && !process.env.PAYLOAD_SECRET) {
  throw new Error("PAYLOAD_SECRET must be set in production.");
}

export default buildConfig({
  serverURL,
  secret: process.env.PAYLOAD_SECRET || "dev-only-secret-change-me",
  admin: {
    user: Users.slug,
    meta: { titleSuffix: " · Hello Kids Admin", icons: [{ url: "/logo-256.png" }] },
    importMap: { baseDir: path.resolve(dirname) },
    components: {
      graphics: { Logo: "/payload/admin/Graphics#Logo", Icon: "/payload/admin/Graphics#Icon" },
      beforeDashboard: ["/payload/admin/Welcome#Welcome"],
      afterNavLinks: ["/payload/admin/NavLinks#NavLinks"],
    },
    // Side-by-side preview of the real page while editing (refreshes on every save).
    livePreview: {
      url: ({ data, collectionConfig, globalConfig }) =>
        globalConfig
          ? PAGE_PATHS[globalConfig.slug] ?? "/"
          : collectionPath(collectionConfig?.slug ?? "", data as Record<string, unknown>),
      globals: Object.keys(PAGE_PATHS),
      collections: ["programs", "facilities", "team", "events", "faqs", "testimonials"],
      breakpoints: [
        { label: "Mobile", name: "mobile", width: 390, height: 844 },
        { label: "Tablet", name: "tablet", width: 768, height: 1024 },
        { label: "Desktop", name: "desktop", width: 1366, height: 900 },
      ],
    },
  },
  // Menu order follows this order (see ./payload/groups.ts).
  collections: [
    // 📥 Parent Leads
    Admissions, VisitBookings, Messages,
    // 🏫 Website Pages (classes appear here, page settings follow from globals)
    Programs,
    // 🧩 Page Content
    Facilities, Team, Events, Testimonials, Faqs,
    // 🖼️ Photos & Files
    Media,
    // ⚙️ Settings
    Users,
  ],
  globals: allGlobals,
  db,
  // Admin password-reset emails. Without a key, emails are printed to the server console.
  email: process.env.RESEND_API_KEY
    ? resendAdapter({
        apiKey: process.env.RESEND_API_KEY,
        defaultFromAddress: (process.env.MAIL_FROM?.match(/<(.+)>/)?.[1] ?? process.env.MAIL_FROM) || "onboarding@resend.dev",
        defaultFromName: "Hello Kids Admin",
      })
    : undefined,
  sharp,
  typescript: { outputFile: path.resolve(dirname, "payload-types.ts") },
  upload: { limits: { fileSize: 10_000_000 } },
  plugins: [
    importExportPlugin({ collections: [{ slug: "admissions" }, { slug: "visit-bookings" }, { slug: "messages" }] }),
    vercelBlobStorage({
      enabled: useBlob,
      // Files are public images; serve them straight from the Blob CDN.
      collections: {
        media: { disablePayloadAccessControl: true },
        // Export/import files contain parents' details: keep them under a secret, unguessable folder.
        exports: { prefix: privateFilesPrefix },
        imports: { prefix: privateFilesPrefix },
      },
      token: process.env.BLOB_READ_WRITE_TOKEN,
      // Upload from the browser straight to Blob (Vercel functions cap request bodies at 4.5 MB).
      clientUploads: true,
    }),
    s3Storage({
      enabled: useS3,
      collections: { media: process.env.S3_PUBLIC_URL
        ? { generateFileURL: ({ filename, prefix }) => `${process.env.S3_PUBLIC_URL!.replace(/\/$/, "")}/${[prefix, filename].filter(Boolean).join("/")}` }
        : true },
      bucket: process.env.S3_BUCKET || "",
      config: {
        endpoint: process.env.S3_ENDPOINT,
        region: process.env.S3_REGION || "auto",
        forcePathStyle: true,
        credentials: {
          accessKeyId: process.env.S3_ACCESS_KEY_ID || "",
          secretAccessKey: process.env.S3_SECRET_ACCESS_KEY || "",
        },
      },
    }),
  ],
});
