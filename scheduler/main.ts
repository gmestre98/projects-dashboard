import { INBOX_REPO } from '../shared/config.ts'
import { GitHub } from '../shared/github.ts'
import { makePush } from './push.ts'
import { runScheduler } from './scheduler.ts'

const token = process.env.INBOX_TOKEN
if (!token) {
  console.log('INBOX_TOKEN is not set yet; nothing to do.')
  process.exit(0)
}

await runScheduler(
  new GitHub(token, process.env.INBOX_REPO || INBOX_REPO),
  new Date(),
  makePush(process.env.PD_FCM_SERVICE_ACCOUNT, process.env.PD_PUSH_TOPIC),
  (m) => console.log(m),
)
