import { Queue } from 'bullmq';
import { redis } from './redisClient';

export const deliveryQueue = new Queue('delivery',{
  connection : redis,
  defaultJobOptions:
  attempts: 5,
  backoff: {
    type: 'exponential',
    delay:5000,
  },
  removeOnComplete : true,
  removeOnFail: false
})