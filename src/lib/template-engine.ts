import fs from 'fs';
import path from 'path';

export class TemplateEngine {
  private static templatesDir = path.join(process.cwd(), 'src', 'templates', 'emails');

  /**
   * Render a template with the provided data
   */
  static render(templateName: string, data: Record<string, string | number>): string {
    try {
      const templatePath = path.join(this.templatesDir, `${templateName}.html`);
      const template = fs.readFileSync(templatePath, 'utf-8');
      
      // Simple template replacement using {{variable}} syntax
      return template.replace(/\{\{(\w+)\}\}/g, (match, key) => {
        return data[key]?.toString() || match;
      });
    } catch (error) {
      console.error(`Failed to render template ${templateName}:`, error);
      throw new Error(`Template ${templateName} not found or could not be rendered`);
    }
  }
}
