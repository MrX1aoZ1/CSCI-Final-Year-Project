const pages = process.env.GITHUB_PAGES === "1";
const basePath = pages ? process.env.PAGES_BASE_PATH || "/CSCI-Final-Year-Project" : "";

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  distDir: process.env.NEXT_DIST_DIR || ".next",
  ...(pages
    ? {
        output: "export",
        basePath,
        trailingSlash: true,
      }
    : {}),
};

export default nextConfig;
