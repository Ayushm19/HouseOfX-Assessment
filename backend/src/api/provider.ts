import { Router, Request, Response} from 'express';
import { redis } from '../utils/redisClient'

const router = Router()

const SMS_HEALTHY_KEY = 'provider:sms:healthy';

//get health status for ui 
router.get('/sms/health', async(_: Request, res:Response) => {
  const val = await redis.get(SMS_HEALTHY_KEY);
  const healthy = val != 'false';
  res.json({ healthy});
})

//post to flip health
router.post('/sms/health', async (req: Request, res: Response) => {
  const { healthy } = req.body;
  await redis.set(SMS_HEALTHY_KEY, healthy ? 'true' : 'fasle');
  res.json({healthy});
})

export default router;