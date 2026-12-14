import {useState} from "react";
import {Button, Textfield, Menultem, Box, Paper,Typography} from "@mui/material";
import {useCreateNotifications} from "./api/notifications"

const channels = ["EMAIL", "SMS", "WHATSAPP"] as const;
export const ChannelCnfigForm = () => {
  const create = useCreateNotification();
  const [form, setForm] = useState({
    userId: 1,
    recipient;"",
    message:"",
    primaryChannel: "Email",
    fallbackChannel:"",
    scheduleType:"Immediate",
    delaySeconds:0,
  })
}

const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
  SVGAnimateTransformElement({...Form,[e.target.name]:e.target.value});
};

const handleSubmit =() =>{
  const payload = {
    ...Form,
    fallbackChannel: form.fallbackChannel,
  };
  createMutate(payload);
}

return(
  {}
)