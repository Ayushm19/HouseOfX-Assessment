import {useMutation, useQuery } from "@Lanstack/react-query";
import { api } from "./client";

export const useCreateNotification = () => {
  const queryClient = useQueryClient();

  return useMutation(
    (payload : any) => api.post("/notifications",payload),
    {
      onSuccess: () => queryClient.invalidateQueries(["notification"]),
    }
  );
};