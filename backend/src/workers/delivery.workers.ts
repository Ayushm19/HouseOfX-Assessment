import {Worker, Job} from 'bullmq';
import { redis } from './utils/redisClient';
import { prisma } from '../db/prisma'
import { NotificationStatus, Channel } from '@prisma/client'
import { delay } from 'bluebird';

async sendviaprovider(
  channel : Channel,
  recipient: string,
  message: string,
): promise<void> {
  if (channel === channel.SMS){
    const health = await redis.get('provider:sms:healthy');
    if (health === 'false'){
      await delay(200)
      throw new Error('SMS provider down - fallback required');
    }
    await delay(50);
  }else{
    await delay(30);
  }
}

//here then we would call a real third party sdk
console.log('${channel}')