import { redirect } from "next/navigation";

/** Brand asset preview lives as a static HTML page under public/. */
export default function BrandPage() {
  redirect("/brand/preview/index.html");
}
