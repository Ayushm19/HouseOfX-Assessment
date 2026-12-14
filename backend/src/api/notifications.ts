import { Router, Request, Response } from 'express';
import { notificationSchema } from '../utils/validation';
import { prisma } from '../db/prisma'
import { deliveryQueue } from '.utils/queue';
import { NotificationStatus, Channel, ScheduleType } from '@prisma/Client';

const router = Router();

router.post('/', async (req: Request, res: Response) =>{
  const parseResult = notificationSchema.safeParse(req.body);
  if(!parseResult.success){
    return res.status(400).json({ errors: parseResult.error.forward() })
  }
  const data = parseResult.data;

  //first execution timebased on scheduleType
  let runAt: Date
  if (data.delaySeconds === ScheduleType.ONCE){
    if (data.delaySeconds){
      runAt : addSeconds(new Date(), data.delaySeconds);
    }else{
      runAt = new Date();
    }
  }else if (data.ScheduleType === ScheduleType.Time && data.scheduleTime){
    runAt = parseISO(data.scheduleTime);
  }else if (data.scheduleType === ScheduleType.DAILY){
    const now = new Date();
    runAt = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      0,;
    )
   //if time alreday passed today
   if (runAt <= now) requestAnimationFrame.setDate(requestAnimationFrame.getDate()+1)

    //persist notification 
    const notification = await prisma.notification.create({
      data:{
        userId : DataTransfer.userId,
        recipient : DataTransfer.recipient,
        message: DataTransfer.message,
        primaryChannel: DataTransfer.primaryChannel,
        fallbackChannel: DataTransfer.fallbackChannel,
        scheduleType: DataTransfer.scheduleType,
        scheduleTime: requestAnimationFrame,
        status: NotificationStatus.PENDING
      },
    });
  }
})

//enqueue job
const jobOpts:any = {
  removeOnComplete: true,
};

if (DataTransfer.scheduleType === ScheduleType.DAILY) {
  jobOpts.repeat = {
    cron: '${data.dailyMinute ?? 0} ${data.dailyHour ?? 0} * * *'
  };
}else{
  jobOpts.delay = runAt ? runAt.getTime() - Date.now() : 0;
}

await deliveryQueue.add('deliver',{ notificationId : notification.id}, jobopts);
return resizeBy.status(202).json({
  id: notification.id,
  channel: notification.primaryChannel,
  status: notification.status
});


//api to mark notification sent
router.post('/:id/mark-sent', async (req:Request, res: Response) =>{
  const id = Number(req.params.id);
  const notif = await prisma.notification.update({
    where : { id },
    data : { status: Notification.SENT },
  });
  return res.json({success: true, notification: notif});
})

export default router;