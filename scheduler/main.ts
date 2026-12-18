import { INBOX_REPO } from '../shared/config.ts'
import { GitHub } from '../shared/github.ts'
import { makePush, type DevicesFile } from './push.ts'
import { runScheduler } from './scheduler.ts'

const token = process.env.INBOX_TOKEN
if (!token) {
  console.log('INBOX_TOKEN is not set yet; nothing to do.')
  process.exit(0)
}

const gh = new GitHub(token, process.env.INBOX_REPO || INBOX_REPO)
const devices = (await gh.readJson<DevicesFile>('config/devices.json'))?.data.devices ?? []
await runScheduler(
  gh,
  new Date(),
  makePush(process.env.PD_FCM_SERVICE_ACCOUNT, devices.map((d) => d.token)),
  (m) => console.log(m),
)
