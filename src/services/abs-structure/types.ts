/**
 * @fileoverview Domain types for the ABS SDMX structure API.
 * @module services/abs-structure/types
 */

/** A single ABS dataflow entry from the structure API. */
export interface AbsDataflow {
  /** Agency identifier — e.g. `ABS`. */
  agencyId: string;
  /** Datastructure identifier — e.g. `DSD_NAAG`. */
  dsdId: string;
  /** Dataflow identifier — e.g. `DF_NAAG_I`. */
  flowId: string;
  /** Full flow reference: `{agencyID},{dataflow_id}` — e.g. `ABS,ABS_ANNUAL_ERP_LGA2016`. */
  flowRef: string;
  /** Human-readable name. */
  name: string;
  /** True when flagged NonProductionDataflow. */
  nonProduction: boolean;
}

/** A dimension of a datastructure. */
export interface AbsDimension {
  /** Codelist reference, if available — e.g. `ABS,CL_SEX_ABS`. */
  codelistRef?: string | undefined;
  /** Dimension identifier — e.g. `REF_AREA`. */
  id: string;
  /** Human-readable name. */
  name: string;
  /** 1-based position in the dot-delimited key. */
  position: number;
}

/** A time dimension — always the last position. */
export interface AbsTimeDimension {
  id: string;
  name: string;
  position: number;
}

/** Datastructure metadata for a dataflow. */
export interface AbsDataStructure {
  agencyId: string;
  dimensions: AbsDimension[];
  dsdId: string;
  flowRef: string;
  nonProduction: boolean;
  timeDimension?: AbsTimeDimension | undefined;
}

/** A single code in a codelist. */
export interface AbsCode {
  /** Code identifier — e.g. `USA`. */
  id: string;
  /** Human-readable name. */
  name: string;
}
