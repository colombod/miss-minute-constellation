// Consume only a bounded introduction at the start of a microphone turn.
// Never search quoted speech, history, or a model reply for a command.
const greeting=/^(?:hey |hi )?miss minutes?[,!: .]+/i
const lead=/^(?:yeah|yes|yep|okay|ok|alright|all right|sure|hey)[,!: .\s]+/i
const imperative=/^(?:please\s+)?(?:ask|tell|message|send (?:a )?message to|hand off to|chiedi a|di[’']? a|manda un messaggio a)\s+(my agent|the agent|il mio agente|[\p{L}\p{N}_]+)(?=$|[\s,:.!?–—])(?:[\s,:.?!–—]+(.*))?$/isu

export function voiceCommand(transcript,managed){
  const text=transcript.trim().replace(greeting,'').trim()
  if(!managed)return imperative.exec(text)
  const command=text.replace(lead,'').replace(greeting,'').trim()
  const match=imperative.exec(command)
  if(!match||/^(?:me|us|yourself|about|what|when|how|why|where|which|who|if|whether)$/i.test(match[1]))return
  return match
}

// A question about access must read the directory and never become a send.
export function capabilityQuestion(transcript){
  const text=transcript.trim().replace(greeting,'').replace(lead,'')
  return /^(?:can you|(?:why )?can(?:not|['’]t) you) (?:message|contact|reach|send (?:a )?message to) ([a-z][a-z0-9_]{0,47})[?.!]*$/i.exec(text)?.[1]
}
