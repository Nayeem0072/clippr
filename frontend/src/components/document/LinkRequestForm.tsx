import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { linksApi } from "../../api/links";
import { useAuth } from "../../hooks/useAuth";
import { MAX_REQUEST_MESSAGE, MAX_REQUEST_NAME } from "../../lib/secretLink";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { Textarea } from "../ui/Textarea";

interface LinkRequestFormProps {
  linkKey: string;
  /** The paste owner's handle. */
  owner: string;
}

/** Asks a paste's owner to open its expired link again. Visitors without an account give their name. */
export default function LinkRequestForm({ linkKey, owner }: LinkRequestFormProps) {
  const { user } = useAuth();
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const send = useMutation({
    mutationFn: () => linksApi.request(linkKey, { name: user ? undefined : name.trim(), message: message.trim() || undefined }),
  });

  if (send.isSuccess) {
    return <p role="status" className="link-sent">Request sent to @{owner}. If they open the paste again, this same link will show it, so check back later.</p>;
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        send.mutate();
      }}
    >
      {user
        ? <p>You're asking as @{user.handle}.</p>
        : <Input id="link-request-name" label="Your name" required maxLength={MAX_REQUEST_NAME} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />}
      <Textarea id="link-request-message" label="Message (optional)" rows={3} style={{ minHeight: 90, fontFamily: "inherit" }} maxLength={MAX_REQUEST_MESSAGE} value={message} onChange={(e) => setMessage(e.target.value)} />
      {send.error && <p role="alert" className="link-error">{send.error.message}</p>}
      <Button type="submit" loading={send.isPending} disabled={!user && !name.trim()}>Send request</Button>
    </form>
  );
}
