import { z } from 'zod';
import { Channel, ScheduleType } from '@prisma/client'

export const notifications = z.object({
  userId: z.number(),
  recipient: z.string().email(),
  message: z.string().min(1)
  primaryChannel: z.nativeEnum(channel),
  fallbackChannel: z.nativeEnum(channel).optional(),
  scheduleType: z.nativeEnum(scheduleType),
  scheduleTime: z.string().optional(),
});