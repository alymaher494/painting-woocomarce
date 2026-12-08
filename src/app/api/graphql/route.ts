import { NextResponse } from "next/server";
import { postToWordpress } from "@/lib/wordpress";

/**
 * Same-origin GraphQL proxy for client components.
 *
 * Browsers never talk to WordPress directly, so CORS and a stale build-time
 * `NEXT_PUBLIC_WORDPRESS_API_URL` cannot break category/product loading.
 */
export async function POST(request: Request) {
  let body: { query?: string; variables?: Record<string, unknown> };

  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { errors: [{ message: "Invalid JSON body" }] },
      { status: 400 }
    );
  }

  if (!body?.query) {
    return NextResponse.json(
      { errors: [{ message: "Missing GraphQL query" }] },
      { status: 400 }
    );
  }

  const data = await postToWordpress(body.query, body.variables);

  if (data === null) {
    return NextResponse.json(
      { errors: [{ message: "WordPress API unavailable" }] },
      { status: 502 }
    );
  }

  return NextResponse.json({ data });
}
