import { redirect } from "next/navigation";

/** The developer panel lives at the discreet path /xx/xxx/xx/developer. */
export default function DeveloperAlias() {
  redirect("/xx/xxx/xx/developer");
}
