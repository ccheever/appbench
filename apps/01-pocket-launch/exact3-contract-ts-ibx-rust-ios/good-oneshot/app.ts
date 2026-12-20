// Pure TypeScript helper module compiled to browser ESM (web) and ibex3 .ibc bytecode (iOS) (LLP 1208).
// Export ONLY functions invoked as `resource` calls from app.contract (unused exports are refused by exact-ts-build).

interface RegionChip {
  id: string;
  label: string;
  testId: string;
}

const REGION_IDS: readonly string[] = ["All", "us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"];

function chipTestId(id: string): string {
  if (id === "All") {
    return "filter-region-all";
  }
  return "filter-region-" + id;
}

export function regionChips(): RegionChip[] {
  return REGION_IDS.map((id) => ({ id: id, label: id, testId: chipTestId(id) }));
}
