import { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/api/", "/admin/", "/dashboard/", "/config/"],
      },
    ],
    sitemap: "https://www.liciteagora.com.br/sitemap.xml",
  };
}
