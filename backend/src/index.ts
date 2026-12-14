import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import notificationRouter from './api/notifications';
import providerRouter from './api/provider';

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

app.use('/api/notifications', notificationsRouter);
app.use('api/provider', providerRouter);

const PORT = process.env.API_PORT;
app.listen(PORT, () => console.log('API Listening on ${PORT'));