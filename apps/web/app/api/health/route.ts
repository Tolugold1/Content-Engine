import { featureStatus } from "@content-engine/config";
import { COST_PROFILE, describeCosts } from "@content-engine/core";
import { getRepository } from "@content-engine/db";
import { NextResponse } from "next/server";

/** Liveness plus which integrations are configured (no secrets). */
export async function GET() {
  return NextResponse.json({
    ok: true,
    service: "web",
    data: getRepository().kind,
    costProfile: COST_PROFILE,
    costs: describeCosts(),
    features: featureStatus(),
  });
}
