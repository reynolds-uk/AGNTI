// A model server on this computer can also offer models that run on a company's computers, and passes on what it is asked. They
// end in "cloud", such as "large:120b-cloud". An AI on this computer is told what the owner allowed no company, so these are not
// among them.
export const passedOn = (model: string): boolean => /(?:^|[:/_-])cloud$/i.test(model.trim());
export const PASSED_ON = "This model runs on a company's computers and not on yours, though it is asked from here. Choose one that runs here.";
