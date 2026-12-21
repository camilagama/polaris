const NO_BREAK_SPACE = /\u00a0/g;

export const attentionLinkName = (text: string) => (name: string) =>
  name.replace(NO_BREAK_SPACE, " ") === text;
