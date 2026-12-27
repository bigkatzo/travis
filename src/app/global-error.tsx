"use client";

import { useEffect } from "react";
import { BrandErrorScreen } from "@/components/brand/BrandErrorScreen";

/**
 * Root-layout failures replace the document. Bring our own html/body + theme.
 */
export default function GlobalError({
  error,
  retry,
  reset,
}: {
  error: unknown;
  retry?: () => void;
  reset?: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const tryAgain = () => {
    (retry ?? reset)?.();
  };

  return (
    <html lang="en">
      <head>
        <title>Something went wrong · Travis</title>
        <meta name="robots" content="noindex" />
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var k="travis_theme";var p=localStorage.getItem(k);if(p!=="light"&&p!=="dark"&&p!=="system")p="system";var d=window.matchMedia("(prefers-color-scheme: dark)").matches;var r=p==="dark"||(p==="system"&&d)?"dark":"light";document.documentElement.setAttribute("data-theme",r);document.documentElement.style.colorScheme=r;document.documentElement.style.backgroundColor=r==="dark"?"#171921":"#F6F5EF";}catch(e){}})();`,
          }}
        />
      </head>
      <body
        style={{
          margin: 0,
          fontFamily:
            'var(--font-body), "Nunito", system-ui, -apple-system, sans-serif',
        }}
      >
        <BrandErrorScreen
          badge="Error"
          title="Hit some turbulence"
          body="Something went wrong. Try reloading or head back to your trips."
          expression="concerned"
          fullDocument
          actions={[
            { label: "Try again", onClick: tryAgain, primary: true },
            { label: "My Trips", href: "/app" },
          ]}
        />
      </body>
    </html>
  );
}
