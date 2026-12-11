declare module "isomorphic-dompurify" {
  const DOMPurify: ((dirty: string, config?: object) => string) & {
    sanitize: (dirty: string, config?: object) => string;
  };
  export default DOMPurify;
  export { DOMPurify as sanitize };
}

declare module "@vercel/analytics/react" {
  import { ComponentType } from "react";
  export const Analytics: ComponentType<{ mode?: string }>;
}

declare module "mercadopago" {
  export const MercadoPagoConfig: any;
  export const Preference: any;
  export const Payment: any;
  export const Customer: any;
  export const PreApproval: any;
  export const PreApprovalPlan: any;
}

declare module "puppeteer-core" {
  export default class Puppeteer {
    static launch(options?: any): Promise<any>;
  }
  export const launch: (options?: any) => Promise<any>;
}
