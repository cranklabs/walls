import { db } from "."
import { createHeartQueries } from "./heart-queries"
import { heart } from "./schema"

export const {
  getHeartCount,
  hasHearted,
  getHeartState,
  addHeart,
  removeHeart,
  setHeart,
} = createHeartQueries(db, heart)
