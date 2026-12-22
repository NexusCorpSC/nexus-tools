import "server-only";
/** Le Job Board des organisations : une seule porte d'entrée, un fichier par rôle dans `lib/job-board/`. */
export {
  type DbContract,
  ContractError,
  type Actor,
  jobBoardAccess,
  myOrgIds,
} from "@/lib/job-board/store";
export {
  type BoardFilters,
  listJobBoard,
  listReviewQueue,
  getContractDetail,
  meritRanking,
  contractSummary,
} from "@/lib/job-board/read";
export {
  type ContractInput,
  createContract,
  type ContractChange,
  changeContract,
} from "@/lib/job-board/contracts";
export {
  type TakeInput,
  takeContract,
  leaveContract,
} from "@/lib/job-board/parts";
export {
  type DeliveryInput,
  declareDelivery,
  type ReviewInput,
  reviewDelivery,
} from "@/lib/job-board/deliveries";
export {
  getJobAlertsOff,
  setJobAlertsOff,
  listJobNotices,
  countUnseenJobNotices,
  markJobNoticesSeen,
} from "@/lib/job-board/notices";
export { getAppJobBoard, jobBellState } from "@/lib/job-board/app";
