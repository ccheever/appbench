// Pure helper module (browser ESM on web, ibex3 .ibc on iOS). Only resource-called functions are exported.

interface RegionChip {
  id: string;
  label: string;
  testId: string;
}

const CHIPS: readonly RegionChip[] = [
  { id: "All", label: "All", testId: "filter-region-all" },
  { id: "us-west-2", label: "us-west-2", testId: "filter-region-us-west-2" },
  { id: "us-east-1", label: "us-east-1", testId: "filter-region-us-east-1" },
  { id: "eu-central-1", label: "eu-central-1", testId: "filter-region-eu-central-1" },
  { id: "ap-northeast-1", label: "ap-northeast-1", testId: "filter-region-ap-northeast-1" },
];

export function regionChips(): RegionChip[] {
  return CHIPS.slice();
}
