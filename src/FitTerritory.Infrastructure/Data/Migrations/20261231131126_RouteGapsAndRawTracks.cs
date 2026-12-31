using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FitTerritory.Infrastructure.Data.Migrations
{
    /// <inheritdoc />
    public partial class RouteGapsAndRawTracks : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int[]>(
                name: "RouteBreaks",
                table: "Activities",
                type: "integer[]",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "ActivityRawTracks",
                columns: table => new
                {
                    ActivityId = table.Column<Guid>(type: "uuid", nullable: false),
                    ReadingsJson = table.Column<string>(type: "jsonb", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ActivityRawTracks", x => x.ActivityId);
                    table.ForeignKey(
                        name: "FK_ActivityRawTracks_Activities_ActivityId",
                        column: x => x.ActivityId,
                        principalTable: "Activities",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "ActivityRawTracks");

            migrationBuilder.DropColumn(
                name: "RouteBreaks",
                table: "Activities");
        }
    }
}
