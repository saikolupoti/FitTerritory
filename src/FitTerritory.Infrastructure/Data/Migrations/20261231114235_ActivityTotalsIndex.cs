using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FitTerritory.Infrastructure.Data.Migrations
{
    /// <inheritdoc />
    public partial class ActivityTotalsIndex : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Activities_UserId",
                table: "Activities");

            migrationBuilder.CreateIndex(
                name: "IX_Activities_UserId_Status",
                table: "Activities",
                columns: new[] { "UserId", "Status" })
                .Annotation("Npgsql:IndexInclude", new[] { "DistanceMeters" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Activities_UserId_Status",
                table: "Activities");

            migrationBuilder.CreateIndex(
                name: "IX_Activities_UserId",
                table: "Activities",
                column: "UserId");
        }
    }
}
