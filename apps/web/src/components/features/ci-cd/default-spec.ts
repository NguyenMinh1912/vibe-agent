export const DEFAULT_WORKFLOW_SPEC = `name: My workflow
branch: main
steps:
  - name: Hello
    type: script
    script: |
      echo "hello from CI/CD"
      pwd
      ls -la
`;
